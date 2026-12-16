import { artUrl } from './data.ts';
import type { Game, Wing } from './data.ts';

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
export function displayFont(language: string) {
  return language === 'en' ? 'Georgia, Cambria, Times New Roman, serif' :
    'KaiTi, STKaiti, Kaiti SC, Songti SC, Noto Serif CJK SC, serif';
}
export function words(g: Game, text: string, x: number, y: number, size: number, color = ink,
  options: { bold?: boolean; serif?: string; width?: number; align?: 'left'|'center'|'right'; counter?:boolean } = {}) {
  const node = g.text(text, { x, y, size: Math.max(theme.font.caption, size), color, bold: options.bold, retainLastText: options.counter,
    align: options.align ?? 'left', layer: g.ui,
    fontFamily: options.serif ? displayFont(options.serif) : 'Microsoft YaHei UI, Segoe UI, sans-serif' });
  if (options.width && node.width > options.width) node.scaleX = options.width/node.width;
  return node;
}
/** Reserve the image's depth now so report text and controls are available
 * on the very first frame, even on a cold texture cache. */
export function placeArt(g: Game, w: Wing, id: string, x: number, y: number, width: number, height: number) {
  const layer = g.sprite(undefined, g.ui);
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
  tap: () => void, role: 'primary'|'secondary'|'text' = 'secondary') {
  const use = () => { g.sfx.play('tap'); tap(); };
  const ui = w.ui.button(w.text(key), { x, y, width, role, size: role === 'primary' ? theme.font.body : theme.font.caption }, use);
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
