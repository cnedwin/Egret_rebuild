import type { PlayGame, Sprite, ViewDescription, ViewPart } from '@egret/2d';
import { theme } from './chrome.ts';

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
  const gap = settings ? 4 : 8, padding = settings ? 8 : 14;
  const height = 2*padding + (children.length-1)*gap
    + children.reduce((sum,part) => sum + (typeof part.height === 'number' ? part.height : 32),0);
  return {...view, area:'safe', root:{...veil, children:[
    {...card, width:settings ? 650 : 570, height, gap, padding, children}
  ]}};
}

// The touch stick and keys live on the engine's glass layer, above game.ui, where Wing's modal sheets open.
// While a sheet is open they are hidden, so they neither cover its buttons nor take the touches meant for them.
type Sheet = ReturnType<PlayGame['show']>;
const sheets = new Set<Sheet>();
let glass: Sprite[] = [];
function showGlass() {
  for (const sheet of sheets) {
    let open = false;
    try { open = sheet.visible; } catch { /* A disposed view counts as closed. */ }
    if (!open) sheets.delete(sheet);
  }
  for (const node of glass) if (!node.isDisposed) node.visible = sheets.size === 0;
}
/** The touch controls of the scene on show; a restart replaces them with the next scene's. */
export function hideUnderSheets(nodes: Sprite[]) {
  glass = nodes;
  showGlass();
}

const installed = new WeakSet<PlayGame['engine']>();
export function fitShellControls(game: PlayGame) {
  if (installed.has(game.engine)) return;
  const show = game.show.bind(game) as PlayGame['show'];
  game.show = (description, options) => {
    const fitted = fitShellSheet(description);
    const sheet = show(fitted, options);
    if (!fitted.modal) return sheet;
    sheets.add(sheet);
    showGlass();
    for (const end of ['close', 'dispose'] as const) {
      const original = sheet[end].bind(sheet);
      sheet[end] = () => {
        try { original(); } finally { sheets.delete(sheet); showGlass(); }
      };
    }
    return sheet;
  };
  installed.add(game.engine);
}
