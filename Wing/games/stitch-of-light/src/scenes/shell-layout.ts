import type { PlayGame, PlayView, ViewDescription, ViewPart } from '@egret/2d';
import { board, page, theme } from './chrome.ts';

/** The colours of the sheets: their keys are lacquered like the rest of the stage, and the frame of the focus is light.
 * Little of the dimming is left to them, so that the stage behind stays a stage. */
const lacquer = { button: 0x8a2f26, buttonText: 0xffeed3, accent: 0xfff0c4, track: 0x7d4a3c, radius: 6, dim: .22 };

// Wing owns the bindings, focus and pause state of these three modal sheets.
// Reflow their view descriptions before the engine builds the semantic tree.
export function fitShellSheet(view: ViewDescription): ViewDescription {
  const veil = view.root;
  if (!view.modal || veil.type !== 'panel' || veil.name !== 'veil') return view;
  const card = veil.children?.[0];
  if (card?.type !== 'panel' || card.name !== 'card' || !card.children) return view;
  const settings = card.children.some(part => part.name === 'calm');
  const primary = card.children.some(part => part.name === 'resume') ? 'resume' : 'close';
  if (!card.children.some(part => part.name === primary)) return view;
  const size = theme.font.caption, target = theme.height.secondary;

  function fit(part: ViewPart): ViewPart {
    if (part.type === 'panel' && part.layout === 'row')
      return {...part, height:target, children:part.children?.map(fit)};
    if (part.type === 'text')
      return {...part, size:Math.max(size,part.size ?? size), ...(part.width === 110 ? {width:160} : {})};
    if (part.type === 'button' || part.type === 'toggle') {
      const height = part.name === primary ? theme.height.primary : target;
      return {...part, size:part.name === primary ? theme.font.body : size, height,
        ...(typeof part.width === 'number' ? {width:Math.max(target,part.width)} : {})};
    }
    return part;
  }
  let children = card.children.filter(part => part.type !== 'space').map(fit);
  if (settings) {
    const calm = children.find(part => part.name === 'calm');
    const close = children.find(part => part.name === 'close');
    if (calm && close) {
      children = children.filter(part => part !== calm && part !== close);
      children.push({type:'panel', layout:'row', align:'center', gap:12, height:theme.height.primary,
        children:[{...calm, width:'fill'}, {...close, width:240}]});
    }
  }
  const gap = settings ? 4 : 8, padding = settings ? 18 : 14;
  const height = 2*padding + (children.length-1)*gap
    + children.reduce((sum,part) => sum + (typeof part.height === 'number' ? part.height : 32),0);
  return {...view, area:'safe', skin:{...view.skin, ...lacquer}, root:{...veil, color:0x14070a, alpha:.3, children:[
    {...card, alpha:0, width:settings ? 670 : 570, height, gap, padding, children}
  ]}};
}

/** The names of the keys of a sheet, down to those in its rows. */
const keysOf = (part: ViewPart): string[] =>
  part.type === 'button' && part.name ? [part.name] : 'children' in part ? (part.children ?? []).flatMap(keysOf) : [];

/** What lies behind an open sheet goes out of focus and comes back when it closes: the stage, and the page of words and
 * controls over it. A sheet that takes the place of another, as Settings do of the pause, keeps it so. */
let open = 0;
function soften(game: PlayGame, view: PlayView): PlayView {
  const layers = [game.world, page(game)];
  open++;
  for (const layer of layers) layer.renderEffect = { blurRadius: 5 };
  let shut = false;
  const sharpen = () => {
    if (shut) return;
    shut = true;
    if (--open === 0) for (const layer of layers) if (!layer.isDisposed) layer.renderEffect = undefined;
  };
  for (const end of ['close', 'dispose'] as const) {
    const run = view[end].bind(view);
    view[end] = () => { run(); sharpen(); };
  }
  return view;
}

/**
 * Lays out Wing's sheets as they open. Each setup wraps `game.show` again, and Wing hands a setup the game's own
 * `show` to wrap, so a sheet is laid out once. The touch stick and keys lie on the engine's glass layer, above
 * game.ui, where Wing's modal sheets open: the engine hides them while a modal view is open, so they neither cover a
 * sheet's buttons nor take the touches meant for them.
 */
export function fitShellControls(game: PlayGame) {
  const show = game.show.bind(game) as PlayGame['show'];
  // The world outlives a change of scene, and a sheet may have been open.
  open = 0;
  game.world.renderEffect = undefined;
  game.show = (description, options) => {
    const sheet = fitShellSheet(description);
    if (sheet === description) return show(sheet, options);
    const view = show(sheet, options), card = view.get('card'), { width, height } = view.rect('card')!;
    // The board of the sheet is a drawing under its parts, so it takes the gradient and the rim of the other boards.
    card.addChildAt(game.sprite(g => { board(g, 0, 0, width, height, 26, .97); }), 0);
    for (const name of keysOf(sheet.root)) {
      const { width, height } = view.rect(name)!;
      view.get(name).addChildAt(game.sprite(g => g.lineStyle(1.5, 0xf2c36d, .8).beginLinearGradientFill(0, 0, 0, height, [
        { offset: 0, color: 0xfff2d8, alpha: .3 }, { offset: .48, color: 0xfff2d8, alpha: .05 }, { offset: 1, color: 0x1c0508, alpha: .3 }
      ]).drawRoundRect(1, 1, width - 2, height - 2, 12).endFill()), 0);
    }
    return soften(game, view as PlayView) as ReturnType<typeof show>;
  };
}
