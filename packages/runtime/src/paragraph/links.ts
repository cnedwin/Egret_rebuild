// SPDX-License-Identifier: Apache-2.0
// The links of rich text. A run with an href is a link; its boxes are found in the geometry of the laid-out paragraph,
// so a link that wraps has a box on each of its lines, and a point is found in them as a pick finds a hit area.
import { EgretError } from '../EgretError.js';
import { createEventType } from '../Event.js';
import type {
  ParagraphLink,
  ParagraphRequest,
  ParagraphTextBox,
  ParagraphTextEvents,
  ParagraphTextGeometry
} from './types.js';

/** The events of rich text, by their Egret names. */
export const TextEvent: ParagraphTextEvents = Object.freeze({
  LINK: createEventType<ParagraphLink>('egret.text.link', { bubbles: false, cancelable: false })
});

const NONE: readonly ParagraphLink[] = Object.freeze([]);

/**
 * The links of a request as its layout shows them, in source order. Runs next to each other with the same href are one
 * link. Each box spans the characters of the link on one line and the whole height of that line, so that a finger
 * between the glyphs of a line still finds it.
 */
export function paragraphLinksOf(
  request: ParagraphRequest,
  geometry: ParagraphTextGeometry | undefined
): readonly ParagraphLink[] {
  const runs = request.runs;
  if (runs === undefined) return NONE;
  const ranges: { start: number; end: number; href: string }[] = [];
  for (const run of runs) {
    const href = run.href;
    if (href === undefined) continue;
    const last = ranges[ranges.length - 1];
    if (last !== undefined && last.end === run.start && last.href === href) last.end = run.end;
    else ranges.push({ start: run.start, end: run.end, href });
  }
  if (ranges.length === 0) return NONE;
  // A request with a link always asks for geometry; a cache that lost it cannot place the link.
  if (geometry === undefined) throw new EgretError('PARAGRAPH_PROVIDER_RESULT_INVALID');
  const links: ParagraphLink[] = [];
  for (const { start, end, href } of ranges) {
    const boxes: ParagraphTextBox[] = [];
    for (const rect of geometry.getSelectionRects(start, end)) {
      const line = geometry.lines[rect.lineIndex]!;
      boxes.push(
        Object.freeze({
          left: rect.left,
          top: Math.min(line.top, rect.top),
          right: rect.right,
          bottom: Math.max(line.bottom, rect.bottom)
        })
      );
    }
    links.push(Object.freeze({ href, text: request.text.slice(start, end), start, end, boxes: Object.freeze(boxes) }));
  }
  return Object.freeze(links);
}

/** The link whose box holds a point: left and top edges in, right and bottom edges out, so a shared edge hits once. */
export function paragraphLinkAt(links: readonly ParagraphLink[], x: unknown, y: unknown): ParagraphLink | undefined {
  if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y))
    throw new EgretError('PARAGRAPH_GEOMETRY_POINT_INVALID');
  for (const link of links)
    for (const box of link.boxes) if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) return link;
  return undefined;
}
