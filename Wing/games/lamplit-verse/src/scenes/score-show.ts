import { sealArt } from './art-slots.ts';
import { Bitmap, type AssetLease, type DisplayObject, type PlayGame, type Sprite, type Texture } from '@egret/2d';
import { createBitmapText, parseBitmapFont, type BitmapText } from '@egret/engine/bitmapfont';
import { createParticleEmitter, type ParticleEmitter } from '@egret/engine/particles';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import type { Bill, ScoreStep } from '../state.ts';
import { poemFrame, scoreRecital, type RecitalBeat } from '../recital.ts';
import { scoreTone, sfx } from '../sound.ts';
import { text as phrase } from '../words.ts';
import { writingCrane } from './river-crane.ts';
import { cardOf } from './desk-art.ts';
import { paintScroll } from './poem-scroll.ts';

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
  onVisibleTotal?: (total: number) => void;
  onDone: () => void;
}
export interface ScoreShow { update(seconds: number): void; dispose(): void }

const colors = { ink: 0x142322, paper: 0xffe4ac, gold: 0xf9bd66, fire: 0xf07535, red: 0xac3327 };
/** The rim of the inkstone on the desk top (the `table-desk` picture's top right, beside *Forms*): the ink bloom
 * spreads from here. */
const inkstone = { x: 431, y: 352 };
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
  const { bill } = opts;
  const recital = scoreRecital(bill, opts.priorScore, opts.target, opts.bloomMultiplier);
  const root = game.sprite(undefined, game.ui);
  const wash = game.sprite(g => g.beginFill(0x082020, .62).drawRect(0, 0, 450, 800).endFill(), root);
  wash.visible = false;
  // Egret 的矢量遮罩读自身 Graphics；纹理就绪后改以墨滴 alpha 的湿边揭开整张案面。
  const inkMask = game.sprite(g => {
    g.beginFill(0xffffff).drawCircle(0, 0, 35);
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4;
      g.drawCircle(Math.cos(a) * 29, Math.sin(a) * 25, 10 + i % 5);
    }
    g.endFill();
  }, root);
  inkMask.x = inkstone.x; inkMask.y = inkstone.y;
  wash.mask = inkMask;
  let maskBitmap: Bitmap | undefined;
  let bigText: BitmapText | undefined;

  const ledger = game.sprite(g => {
    // 幅心保持透色；上下牙边用错落线段勾出装裱纸口。
    g.beginFill(0x152323, .96).moveTo(23, 112).lineTo(88, 110).lineTo(176, 113).lineTo(332, 110)
      .lineTo(428, 113).lineTo(423, 257).lineTo(349, 258).lineTo(197, 256).lineTo(22, 260).endFill();
    g.lineStyle(1, 0xa68b66, .74).moveTo(30, 116).lineTo(420, 116)
      .moveTo(30, 252).lineTo(419, 252);
    g.lineStyle(2, colors.gold, .58).moveTo(35, 125).lineTo(35, 119).lineTo(52, 119)
      .moveTo(415, 244).lineTo(415, 249).lineTo(398, 249);
  }, root);
  const text = (words: string, x: number, y: number, size: number, color: number, layer = ledger) =>
    game.text(words, { x, y, size, color, layer, align: 'center', baseline: 'middle', fontFamily: 'Georgia, "Times New Roman", serif' });
  text(opts.pattern, 225, 134, 21, colors.paper);
  const digits = game.sprite(undefined, ledger);
  digits.x = 163; digits.y = 179;
  const startValue = bill.initialBase * bill.initialMultiplier;
  const fallback = text(String(startValue), 0, 0, 44, colors.gold, digits);
  const formula = text(bill.initialBase + ' × ' + bill.initialMultiplier, 163, 226, 16, 0xe5c397);
  // A separate target slip gives the fire a physical destination and keeps
  // four- or five-digit scores clear of the target in the English layout.
  const forTarget = game.sprite(g => {
    g.beginFill(0xe9d2ab).moveTo(292, 154).lineTo(396, 153).lineTo(394, 206)
      .lineTo(371, 205).lineTo(342, 207).lineTo(291, 205).endFill();
    g.lineStyle(1, 0x97633b, .8).moveTo(299, 159).lineTo(387, 159)
      .moveTo(298, 201).lineTo(388, 201);
  }, ledger);
  text(wing.text('target'), 343, 170, 13, 0x674528, forTarget);
  text(String(opts.target), 343, 189, 21, 0x412f24, forTarget);
  const status = text('', 343, 224, 15, 0xefc17f);
  const tally = game.sprite(undefined, ledger);
  const markGap = 15;
  const markX = (i: number) => 225 + (i - (recital.beats.length - 1) / 2) * markGap;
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
  const motions: Array<{ stop(): void }> = [];
  let lit: { node: DisplayObject; previous: DisplayObject['renderEffect'] } | undefined;
  const stamps = new Map<number, Sprite>();
  const strokes: { node: Sprite; x: number; y: number; age: number; color: number }[] = [];
  const calm = () => wing.settings.values.calm || game.reducedMotion;
  // The fifth seal can start at x=301 with a rotated half-width of 40.
  // Mirror the perch below the target and keep even the longest branch clear.
  const branch = writingCrane(game,ledger,413,246,opts.sealAnchors.length>=4 ? -.32 : -.4);
  const written: ReturnType<typeof cardOf>[] = [];
  // Prepare the borrowed slip art while the strings are sounding. No decode
  // or animation callback gates settlement, and a losing hand builds none of it.
  const paper = won ? game.sprite(g => {
    g.beginFill(0x102122,.95).drawRect(0,253,450,201).endFill()
      .beginFill(0xeed8ac).drawRect(23,209,404,244).endFill();
  }, ledger) : undefined;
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
      const scale = Math.min(.85, 208 / Math.max(1, bigText.width));
      bigText.display.scaleX = bigText.display.scaleY = scale;
      bigText.display.x = -bigText.width * scale / 2;
      bigText.display.y = -bigText.height * scale / 2;
    } else fallback.text = String(n);
  }
  void resources(game, wing).then(pages => {
    if (disposed || root.isDisposed) return;
    // 一个 BMFont 网格复用同页不同字形；数字更新只换字串，跳动补间挂在其父节点。
    bigText = createBitmapText({ font: scoreFont, pages: [pages.digits], text: String(shown), letterSpacing: -7 });
    bigText.display.scaleX = bigText.display.scaleY = .86;
    digits.addChild(bigText.display);
    fallback.visible = false;
    setDigits(shown, displayedTotal);
    maskBitmap = new Bitmap(pages.ink);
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
      .find(a => a.id === (step.sealId || step.cardId)) || { x: 225, y: 401, id: '' };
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
    wash.alpha = calm() ? .32 : .78;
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
    wing.juice.popup(a.x, a.y - 27, '+' + delta, { color: isSeal ? 0xffa17c : 0xffdc90, size: 20,
      rise: calm() ? 0 : 32 });
    scoreTone(game, beat.note);
    sfx(game, isSeal ? 'seal' : 'glyph');
    shownFrom = shown; shownTo = step.subtotal; roll = 0;
    digits.scaleX = digits.scaleY = calm() ? 1 : 1.15;
    motions.push(game.tween(digits).to({ scaleX: 1, scaleY: 1 }, .15, 'quadOut'));
    formula.text = step.base + ' × ' + step.multiplier;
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
    if (!calm()) flame = game.sprite(undefined, ledger);
    burst('ember', 198, 197, 13);
    burst('gold', 343, 188, 14);
    if (calm()) forTarget.visible = false;
    else {
      // Remove the burned fibres from the actual target face and both labels.
      // The surviving edge is torn, never a fade of the complete rectangle.
      charMask = game.sprite(undefined, ledger);
      forTarget.mask = charMask;
    }
    formula.visible = false;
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
      },ledger);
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
      burst('ember', x, 243, 3); burst('gold', x, 320, 3);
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
    if (!wash.isDisposed) { wash.mask = null; wash.renderEffect = undefined; }
    maskBitmap?.dispose();
    if (paper && !paper.isDisposed) paper.clipRect = undefined;
    if (charMask && !forTarget.isDisposed) forTarget.mask = null;
    if (!root.isDisposed) game.remove(root);
  }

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
          y: k*k*stroke.y + 2*v*k*216 + v*v*187 };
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
        const radius = 24 + 920 * (1 - (1 - bloomTime) ** 2);
        if (maskBitmap) {
          wash.mask = null;
          inkMask.visible = false;
          wash.renderEffect = { alphaMask: maskBitmap, maskRect: { x: inkstone.x - radius, y: inkstone.y - radius, width: 2 * radius, height: 2 * radius } };
        } else {
          inkMask.scaleX = inkMask.scaleY = radius / 43;
        }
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
        formula.text = phrase(wing, 'desk_cap', {a: entry.beforeBase, b: entry.base}) + '   × ' + entry.multiplier;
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
