import { artUrl } from './data.ts';
import type { Game, Wing } from './data.ts';
import { H, W } from './stage.ts';

type Layer = ReturnType<Game['sprite']>;

export const ink = 0x101820, night = 0x0b141b, paper = 0xf2f7f7;
export const jade = 0x007f82, glow = 0x65dcd1, muted = 0xaabdbd;
export const theme = {
  palette: { primary: glow, onPrimary: night, secondary: 0x233538, onSecondary: paper,
    danger: 0x435455, onDanger: 0xffffff, surface: night, onSurface: paper, muted },
  font: { display: 48, title: 32, body: 24, caption: 21 }, radius: 8,
  height: { primary: 88, secondary: 76, text: 76 }
};
export function block(g: Game, x: number, y: number, width: number, height: number, color: number, alpha = 1) {
  const node = g.rect(x + width/2, y + height/2, width, height, color, g.ui);
  node.alpha = alpha;
  node.touchEnabled = false;
  return node;
}
/** Runs `lay` now and whenever the window changes shape, for as long as the scene stands. */
export function onStage(g: Game, w: Wing, lay: () => void) {
  lay();
  w.scenes.scope.use({ dispose: g.browser.onScreenChange(lay) });
}
/** What lies behind a page, drawn out to the edges of the window. With `fit: 'expand'` 0 and 960 are the edges of the
 * design only: a long phone shows more on either side of it, a tablet more above and below, and `g.screen` says how much. */
export function backdrop(g: Game, w: Wing, paint: (p: Layer['graphics'], s: Game['screen']) => void, layer: Layer = g.ui) {
  const node = g.sprite(undefined, layer);
  node.touchEnabled = false;
  onStage(g, w, () => { if (!node.isDisposed) paint(node.graphics.clear(), g.screen); });
  return node;
}
/** A picture of paper or cloth, as large as it takes to cover the window. */
export function coverArt(g: Game, w: Wing, id: string) {
  const sheet = placeArt(g, w, id, 0, 0, W, H);
  onStage(g, w, () => {
    const s = g.screen;
    sheet.scaleX = sheet.scaleY = Math.max(s.width / W, s.height / H);
    sheet.x = s.x + s.width / 2;
    sheet.y = s.y + s.height / 2;
  });
  return sheet;
}
/** A layer that holds what is in it to the edges of `g.safe`, clear of a notch. `h` is -1 for the left edge and 1 for
 * the right one, `v` -1 for the top and 1 for the bottom, and 0 leaves the direction where the design has it. */
export function edgeLayer(g: Game, w: Wing, h: -1|0|1, v: -1|0|1) {
  const layer = g.sprite(undefined, g.ui);
  onStage(g, w, () => {
    const s = g.safe;
    layer.x = h < 0 ? s.x : h > 0 ? s.x + s.width - W : 0;
    // The bar of a phone without a home button lies in the middle: half its height is enough at the bottom.
    layer.y = v < 0 ? s.y : v > 0 ? Math.max(-16, s.y + s.height - H) : 0;
  });
  return layer;
}
export function displayFont(language: string) {
  return language === 'en' ? 'Georgia, Cambria, Times New Roman, serif' :
    'KaiTi, STKaiti, Kaiti SC, Songti SC, Noto Serif CJK SC, serif';
}
export function words(g: Game, text: string, x: number, y: number, size: number, color = ink,
  options: { bold?: boolean; serif?: string; width?: number; align?: 'left'|'center'|'right'; counter?:boolean;
    layer?: Layer; stroke?: number; strokeColor?: number } = {}) {
  const node = g.text(text, { x, y, size: Math.max(theme.font.caption, size), color, bold: options.bold, retainLastText: options.counter,
    align: options.align ?? 'left', layer: options.layer ?? g.ui, stroke: options.stroke, strokeColor: options.strokeColor,
    fontFamily: options.serif ? displayFont(options.serif) : 'Microsoft YaHei UI, Segoe UI, sans-serif' });
  if (options.width && node.width > options.width) node.scaleX = options.width/node.width;
  return node;
}
/** One line of words whose figures stand out: larger, bold and in `accent`. In an upgrade such as `19 → 26` only the
 * figure after the arrow does. A 2D interface has `textRuns` for this; here every stretch is a text of its own. */
export function figures(g: Game, layer: Layer, text: string, x: number, y: number, look: {
  size: number; color: number; accent: number; grow?: number; align?: 'left'|'center'|'right'; width?: number; mark?: RegExp }) {
  const line = g.sprite(undefined, layer), arrow = text.lastIndexOf('→');
  line.touchEnabled = false;
  const mark = look.mark ?? /[+−-]?\d[\d.,/]*(?:%|°)?/g;
  const ready: Promise<void>[] = [], space = look.size * .27;
  let at = 0, end = 0;
  const add = (words: string, figure: boolean) => {
    const bare = words.trim();
    end += (words.length - words.trimStart().length) * space;
    if (!bare) return;
    const node = g.text(bare, { layer: line, x: end, y: 0, baseline: 'middle', color: figure ? look.accent : look.color,
      size: look.size * (figure ? look.grow ?? 1.25 : 1), bold: figure });
    node.touchEnabled = false;
    ready.push(node.ready);
    // A stop in Chinese is as wide as a character, though only its left half is drawn.
    end += node.width + (words.length - words.trimEnd().length) * space + (/[，。、；：]$/.test(bare) ? look.size * .5 : 0);
  };
  for (const found of text.matchAll(mark)) {
    if (found.index < arrow) continue;
    add(text.slice(at, found.index), false);
    add(found[0], true);
    at = found.index + found[0].length;
  }
  add(text.slice(at), false);
  line.scaleX = look.width ? Math.min(1, look.width / Math.max(1, end)) : 1;
  line.x = x - end * line.scaleX * (look.align === 'center' ? .5 : look.align === 'right' ? 1 : 0);
  line.y = y;
  return { line, ready: Promise.all(ready).then(() => {}) };
}
/** Reserve the image's depth now so report text and controls are available
 * on the very first frame, even on a cold texture cache. */
export function placeArt(g: Game, w: Wing, id: string, x: number, y: number, width: number, height: number, parent: Layer = g.ui) {
  const layer = g.sprite(undefined, parent);
  layer.touchEnabled = false;
  const signal = w.scenes.scope.signal;
  const url = artUrl(w,id);
  void g.browser.loadTexture(url).then(async lease => {
    try {
      if (!signal.aborted && !layer.isDisposed) {
        const image = await g.image(url, { x, y, width, height, layer });
        if (!image.isDisposed) image.touchEnabled = false;
      }
    } finally { lease.release(); }
  }).catch(() => { /* The report remains readable on its paper base. */ });
  return layer;
}
export function action(g: Game, w: Wing, key: string, x: number, y: number, width: number,
  tap: () => void, role: 'primary'|'secondary'|'text' = 'secondary', layer: Layer = g.ui) {
  const use = () => { g.sfx.play('tap'); tap(); };
  const ui = w.ui.button(w.text(key), { x, y, width, role, layer: uiLayer(layer),
    size: role === 'primary' ? theme.font.body : theme.font.caption }, use);
  return { use, sprite: ui.sprite };
}
/** A full-page overlay takes the controls below it out of touch and keyboard focus.
 * Keep the engine's pause action above the page, including nested field guides. */
export function coverInterface(g: Game) {
  const hidden: ReturnType<Game['ui']['getChildAt']>[] = [];
  let pause: ReturnType<Game['button']> | undefined;
  for (let i=0; i<g.ui.numChildren; i++) {
    const node = g.ui.getChildAt(i);
    if (!node.visible) continue;
    if ('label' in node && (node as ReturnType<Game['button']>).label?.text === 'II') {
      pause = node as ReturnType<Game['button']>;
    } else {
      hidden.push(node);
      node.visible = false;
    }
  }
  return {
    restore() { for (const node of hidden) if (!node.isDisposed) node.visible = true; },
    raisePause() { if (pause?.parent === g.ui) g.ui.setChildIndex(pause,g.ui.numChildren-1); }
  };
}

/** Both builds use the stage Sprite here; Wing's UI declaration names the 2D entry point. */
export function uiLayer(layer: ReturnType<Game['sprite']>) {
  return layer as unknown as NonNullable<Parameters<Wing['ui']['button']>[1]['layer']>;
}

export function confirmNewRun(g: Game, w: Wing) {
  const signal = w.scenes.scope.signal;
  return new Promise<boolean>(resolve => {
    const cancel = () => finish(false);
    const finish = (replace: boolean) => {
      signal.removeEventListener('abort',cancel);
      dialog.close();
      resolve(replace);
    };
    const dialog = g.show({
      label: w.text('newRun'), modal: true, area: 'safe', uiScale: false,
      root: { type: 'panel', card: true, anchor: 'center', width: 792, height: 286, color: night, alpha: 1,
        children: [
          { type: 'text', text: w.text('newRun'), x: 32, y: 23, width: 720, height: 52,
            size: theme.font.title, color: paper, bold: true },
          { type: 'text', text: w.text('newWarning'), x: 32, y: 87, width: 728, height: 55,
            size: theme.font.body, color: paper },
          { type: 'button', name: 'replace', text: w.text('newRun'), x: 32, y: 179,
            width: 230, height: theme.height.secondary, color: theme.palette.danger, textColor: paper },
          { type: 'button', name: 'keep', text: w.text('keepVoyage'), x: 406, y: 173,
            width: 354, height: theme.height.primary, color: glow, textColor: night }
        ] }
    }, { initialFocus: 'keep', dismiss: cancel, bind: {
      keep: { tap: cancel }, replace: { tap: () => finish(true) }
    } });
    signal.addEventListener('abort',cancel,{once:true});
  });
}

export type MenuItem = { use(): void; sprite?: { alpha:number } };
/** Menus use the same ordered actions for a pointer and a pad. Keep the initial primary action ready on Enter. */
export function menuKeys(g: Game, items: MenuItem[], back?: () => void, onFocus?: (index: number) => void) {
  let index = 0;
  const highlight = () => items.forEach((item,i) => { if(item.sprite) item.sprite.alpha = i === index ? 1 : .82; });
  return () => {
    if (back && g.keys.pressed('pad:b','backspace','escape')) { back(); return; }
    const next = g.keys.pressed('right','down','pad:right','pad:down','tab');
    const prev = g.keys.pressed('left','up','pad:left','pad:up');
    if ((next || prev) && items.length) {
      index = (index + (next ? 1 : -1) + items.length) % items.length;
      highlight();
      onFocus?.(index);
    }
    if (g.keys.pressed('space','enter','pad:a')) items[index]?.use();
  };
}
