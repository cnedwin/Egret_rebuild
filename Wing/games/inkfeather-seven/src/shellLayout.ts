import type { Game, Wing } from './data.ts';
import { theme } from './interface.ts';

type View = Parameters<Game['show']>[0];
type Part = View['root'];

/** Wing supplies the labels, values, focus, bindings and save/return actions.
 * Lay its three modal cards out on the same landscape grid as the expedition. */
export function fitShell(g: Game,w: Wing) {
  const show = g.show.bind(g) as Game['show'];
  g.show = (view, options) => {
    const arranged = layout(view);
    const bindings = options?.bind;
    if (arranged === view || !bindings?.musicDown) return show(arranged,options);

    let feedback = '';
    const bind: Record<string,(typeof bindings)[string]> = { ...bindings, volumeStatus: { text: () => feedback } };
    for (const key of ['music','sfx','voice'] as const) {
      for (const direction of ['Down','Up'] as const) {
        const name = key+direction, original = bindings[name];
        const limited = () => w.settings.values[key] === (direction === 'Down' ? 0 : 1);
        bind[name] = { ...original, color: () => limited() ? theme.palette.surface : theme.palette.secondary,
          tap(state,activation) {
            feedback = limited() ? w.text(direction === 'Down' ? 'volumeMinimum' : 'volumeMaximum') : '';
            if (!feedback) original.tap?.(state,activation);
          } };
      }
    }
    return show(arranged,{ ...options, bind });
  };
}

function layout(view: View): View {
  const veil = view.root;
  if (!view.modal || veil.type !== 'panel' || veil.name !== 'veil') return view;
  const card = veil.children?.[0];
  if (card?.type !== 'panel' || card.name !== 'card' || !card.children) return view;
  const parts = card.children;
  const heading = parts.find(p => p.name === 'heading');
  if (!heading || heading.type !== 'text') return view;
  const primary = parts.find(p => p.name === 'resume' || p.name === 'close');
  if (primary?.type !== 'button') return view;
  const { palette, font, height } = theme;
  const children: Part[] = [{ ...heading, x: 20, y: 8, width: 840, height: 50, size: font.title }];
  const rows = parts.filter(p => p.type === 'panel');
  if (rows.some(row => row.children?.some(p => p.name === 'musicDown'))) {
    // One column for sound, one for language and motion. Keep the volume
    // bindings on their original bars and buttons when moving the rows.
    rows.forEach((row,i) => {
      const items = row.children ?? [];
      if (items.some(p => p.name === 'lang_zh')) {
        const [label,...choices] = items;
        children.push({ ...label, x: 504, y: 66, width: 352, height: 40 });
        choices.forEach((p,j) => children.push({ ...p, x: 504+j*180, y: 112, width: 166, height: height.secondary }));
      } else {
        children.push({ ...row, x: 20, y: 76+i*99, width: 457, height: height.secondary, align: 'center',
          children: items.map(p => p.type === 'button' ? { ...p, width: height.secondary, height: height.secondary } :
            p.type === 'text' ? { ...p, width: 138, height: 32, size: font.caption } : { ...p, height: 14 }) });
      }
    });
    children.push({ type: 'text', name: 'volumeStatus', x: 24, y: 366, width: 400, height: 46,
      size: font.caption, color: palette.muted });
    const calm = parts.find(p => p.name === 'calm');
    if (calm) children.push({ ...calm, x: 504, y: 220, width: 350, height: height.secondary });
  } else if (primary.name === 'resume') {
    parts.filter((p): p is Extract<Part,{type:'button'}> => p.type === 'button' && p !== primary).forEach((p,i) =>
      children.push({ ...p, x: 30+(i%2)*427, y: 70+Math.floor(i/2)*89,
        width: 340, height: height.secondary, size: font.body }));
  } else {
    const lines = parts.filter((p): p is Extract<Part,{type:'text'}> => p.type === 'text' && p !== heading);
    const pitch = Math.min(40, Math.floor(282 / Math.max(1,lines.length)));
    lines.forEach((p,i) => children.push({ ...p, x: 30, y: 60+i*pitch, width: 820,
      height: pitch, size: Math.min(font.body,pitch-3), align: 'center' }));
  }
  children.push({ ...primary, x: 443, y: 350, width: 410, height: height.primary, size: font.body });
  return { ...view, uiScale: false, area: 'safe',
    skin: { ...view.skin, text: palette.onSurface, button: palette.secondary, buttonText: palette.onSecondary,
      accent: palette.primary, track: palette.secondary, size: font.body, radius: theme.radius },
    root: { ...veil, children: [{ ...card, alpha: 1, padding: 0, width: 880, height: 460, layout: 'free', children }] } };
}
