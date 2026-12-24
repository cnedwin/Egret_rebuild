/** The page around the game, as the original had it. A mini game has no page: its host decides all of this. */
import { PAGE } from '../stage.ts';

/**
 * Gives the page what the original's asked for, over what Wing writes into the pages that it makes. A viewport without
 * `viewport-fit=cover` keeps the game clear of a phone's notch, and with `maximum-scale=1` the page does not grow when a
 * finger goes to a field.
 */
export function dressPage(): void {
  const meta = (name: string): Element | null | undefined => document.head?.querySelector?.(`meta[name="${name}"]`),
    viewport = meta('viewport');
  if (!viewport) return;
  if (PAGE.viewport) viewport.setAttribute('content', PAGE.viewport);
  meta('theme-color')?.setAttribute('content', PAGE.color);
  document.documentElement.style.background = document.body.style.background = PAGE.color;
}
