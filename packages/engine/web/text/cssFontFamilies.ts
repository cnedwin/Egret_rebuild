// SPDX-License-Identifier: Apache-2.0
// The family part of a canvas font, from a family list as CSS writes one: `Georgia, "Times New Roman", serif`. Every
// name is quoted and every generic family is left the keyword it is, so `sans-serif` is the browser's sans face and
// not a font of that name, and one name without a comma is quoted as it always was.

/** The generic families of CSS: the browser's own faces, which a quote would make a name. */
const GENERIC = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong'
]);
const SPACE = /\s/;

interface Family {
  readonly name: string;
  readonly generic: boolean;
}

/**
 * The families of a list, in order. The list is cut at the commas outside quotes. An item wholly in quotes is the name
 * between them, a backslash taking the character after it; any other item is its words with their spaces run together,
 * and a generic family when it is one of their keywords. Empty items are left out.
 */
function familiesOf(list: string): Family[] {
  const found: Family[] = [];
  const length = list.length;
  let at = 0;
  while (at < length) {
    while (at < length && SPACE.test(list[at]!)) at++;
    if (at >= length) break;
    const open = list[at]!;
    if (open === '"' || open === "'") {
      let end = at + 1,
        name = '',
        closed = false;
      while (end < length) {
        const char = list[end]!;
        if (char === '\\' && end + 1 < length) {
          name += list[end + 1]!;
          end += 2;
        } else if (char === open) {
          closed = true;
          end++;
          break;
        } else {
          name += char;
          end++;
        }
      }
      let next = end;
      while (next < length && SPACE.test(list[next]!)) next++;
      if (closed && (next >= length || list[next] === ',')) {
        if (name.length !== 0) found.push({ name, generic: false });
        at = next + 1;
        continue;
      }
      // Not one quoted name: the item is taken as it is written, as a name without quotes is.
    }
    let comma = list.indexOf(',', at);
    if (comma < 0) comma = length;
    const words = list.slice(at, comma).trim().replace(/\s+/g, ' ');
    if (words.length !== 0) found.push({ name: words, generic: GENERIC.has(words.toLowerCase()) });
    at = comma + 1;
  }
  return found;
}

const quoted = (name: string): string => '"' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const written = (family: Family): string => (family.generic ? family.name.toLowerCase() : quoted(family.name));

/** The family part of a canvas font for a family list. A list of no family at all is one name, quoted, as before. */
export function cssFontFamilies(list: string): string {
  const families = familiesOf(list);
  return families.length === 0 ? quoted(list) : families.map(written).join(', ');
}

/** The first family of a list alone, for a canvas whose font takes no list. Undefined for a list of one family. */
export function firstCssFontFamily(list: string): string | undefined {
  const families = familiesOf(list);
  return families.length > 1 ? written(families[0]!) : undefined;
}
