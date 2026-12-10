import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { curtainPrint } from './curtain-art.ts';

export const theme = {
  palette: {
    primary: 0xf5c468, onPrimary: 0x281b16, secondary: 0x722f25, onSecondary: 0xfff1d4,
    danger: 0x963f37, onDanger: 0xfff5e2, surface: 0x251f25, onSurface: 0xfaedd2, muted: 0xc7b9a7
  },
  font: { display: 48, title: 32, body: 24, caption: 21 },
  radius: 8, height: { primary: 96, secondary: 76, text: 76 }
};

export const gold = 0xf5c468, cream = 0xffedc8, ink = 0x321e1a, wine = 0x3f2023;

// The faces of the prints, each the one the game was drawn with first and then those of other systems: Microsoft YaHei
// for body words, SimSun for Chinese titles and Georgia for English ones.
const bodyFace = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const songFace = '"SimSun", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif';
const bookFace = 'Georgia, "Times New Roman", serif';

/** Keep a full English word or a Chinese character together on narrow printed sheets. */
export function printLines(game: PlayGame, text: string, width: number, size: number, bold = false): string[] {
  size = Math.max(size, theme.font.caption);
  const ctx=game.canvas.ownerDocument.createElement('canvas').getContext('2d');
  if(!ctx) return [text];
  ctx.font=(bold?'bold ':'')+size+'px '+bodyFace;
  const lines: string[]=[];
  let current='';
  const parts=/[\u3400-\u9fff]/u.test(text) ? /[\x21-\x7e]+|\s+|[^\s]/gu : /\S+|\s+/gu;
  for(const piece of text.match(parts) ?? []) {
    const next=current+piece;
    if(current.trim() && ctx.measureText(next.trimEnd()).width>width){
      lines.push(current.trimEnd());
      current=piece.trimStart();
    } else current=next;
  }
  if(current.trim()) lines.push(current.trim());
  return lines;
}

export function label(game: PlayGame, text: string, x: number, y: number, size: number, color = cream,
    align: 'left' | 'right' | 'center' = 'left', display = false, layer: Sprite = game.ui) {
  return game.text(text, {
    x, y, size: Math.max(theme.font.caption, size), color, align, baseline: 'middle', layer, bold: display,
    fontFamily: display ? (/[\u3000-\u9fff]/.test(text) ? songFace : bookFace) : bodyFace
  });
}

export function line(game: PlayGame, x1: number, y: number, x2: number, color = gold, alpha = .65) {
  return game.sprite(g => g.lineStyle(1, color, alpha).moveTo(x1, y).lineTo(x2, y), game.ui);
}

/** The company's name, its last line at `y`, so that a wrapped English name stays above the rule beneath it.
 * It is left out where its first line would reach up to `clear`, the foot of a control above it. */
export function troupeName(game: PlayGame, wing: WingContext, y: number, clear = 0) {
  const text=wing.text('company'), size=theme.font.caption;
  const lines=printLines(game,text,194,size);
  if (y-(lines.length-1)*24-size/2 < clear) return;
  lines.forEach((s,i)=>label(game,s,151,y-(lines.length-1-i)*24,size,gold,'center'));
}

export function box(game: PlayGame, x: number, y: number, w: number, h: number, color: number, alpha = 1) {
  return game.sprite(g => g.beginFill(color, alpha).drawRect(x, y, w, h).endFill(), game.ui);
}

export function stage(game: PlayGame, wing: WingContext) {
  game.view.x = 0;
  game.view.y = 0;
  wing.slot2d('title-stage', { x: 480, y: 270, width: 960, height: 540, layer: game.world, role: 'backdrop', fallbackDraw: curtainPrint(wing,'title-stage') });
}

/** Playbill portraits use the same replaceable actors as the level, mounted in local coordinates. */
export function puppet(game: PlayGame, wing: WingContext, slot: string, x: number, y: number,
    width: number, height: number, name: string, tapped?: () => void) {
  const frame = game.sprite(undefined, game.ui);
  frame.x = x;
  frame.y = y;
  const opts = { width, height, layer: frame, label: name, role: 'actor', fallbackDraw: curtainPrint(wing,slot,width,height) };
  const actor = wing.slot2d('hero-' + slot.slice(5), opts);
  if (tapped) {
    const target = game.sprite(g => g.beginFill(ink, .001).drawRect(-width/2, -height/2, width, height).endFill(), frame);
    game.onTap(target, tapped, { name });
  }
  return { frame, actor };
}

export function button(game: PlayGame, wing: WingContext, text: string, x: number, y: number,
    width: number, action: () => void, primary = false) {
  const height = primary ? theme.height.primary : theme.height.secondary;
  const b = wing.ui.button(text, {
    x, y, width, height, role: primary ? 'primary' : 'secondary',
    size: primary ? theme.font.body : theme.font.caption
  }, () => { game.sfx.play('click'); action(); });
  const color = primary ? ink : gold;
  game.sprite(g => g.lineStyle(1, color, .55)
    .drawRoundRect(-width/2+4, -height/2+4, width-8, height-8, 6), b.sprite);
  return b;
}

export function sidebar(game: PlayGame, wing: WingContext, heading: string, sub: string, clear = 0) {
  troupeName(game,wing,122,clear);
  line(game, 66, 149, 235);
  const titleSize = wing.language === 'zh' ? 52 : heading.length > 15 ? 24 : 31;
  const lines = printLines(game,heading,226,titleSize,true);
  lines.forEach((words,i) => label(game,words,149,225+(i-(lines.length-1)/2)*(titleSize+2),titleSize,cream,'center',true));
  line(game, 77, 285, 225);
  label(game, sub, 151, 325, 17, cream, 'center');
}
