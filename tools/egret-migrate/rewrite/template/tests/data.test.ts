/** What came over from the original holds together: every name that the code looks up has a slot. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FONTS } from '../src/data/fonts.ts';
import { FIRST_PICTURES, GROUPS, SLICES } from '../src/data/pictures.ts';

const { slots } = JSON.parse(readFileSync(new URL('../slots.json', import.meta.url), 'utf8')) as { slots: { id: string }[] },
  known = new Set(slots.map(slot => slot.id));

test('every picture, border, font and character belongs to a slot', () => {
  const names = [
    ...FIRST_PICTURES,
    ...Object.keys(SLICES),
    ...Object.values(FONTS).map(font => font.picture),
    ...Object.values(GROUPS).flatMap(group => [...group.pictures, ...group.actors, ...group.sounds])
  ];
  assert.deepEqual(
    [...new Set(names)].filter(name => !known.has(name)),
    []
  );
});
